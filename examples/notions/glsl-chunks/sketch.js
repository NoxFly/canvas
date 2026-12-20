/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// GLSL chunks: noise, distances, palettes for shaders of your own. glsl(FBM, code) joins chunks and code; a chunk
// holds what it needs (FBM has VALUE_NOISE and HASH) and defines nothing twice. A shader can also live in a file:
// marble.frag says `#include <fbm>` and `#include "./veins.glsl"`; loadAssets() puts the file it includes in place,
// resolveIncludes() the chunks, and a compile error names the file and its line. Canvas2D paints the fallback colors.
import { createSketch, shader } from "@noxfly/canvas";
import { loadAssets } from "@noxfly/canvas/assets";
import { FBM, glsl, resolveIncludes, VALUE_NOISE } from "@noxfly/canvas/shaders";

const value = shader({
    fragment: glsl(
        VALUE_NOISE,
        `vec4 paint(vec2 uv, vec2 world) {
            float v = valueNoise(world / uScale + vec2(uTime * 0.3, 0.0));
            return vec4(vec3(0.15, 0.35, 0.55) + v * vec3(0.45, 0.6, 0.45), 1.0);
        }`,
    ),
    uniforms: { uScale: 32 },
    fallback: "#4a7194",
});

const clouds = shader({
    fragment: glsl(
        FBM,
        `vec4 paint(vec2 uv, vec2 world) {
            float v = fbm(world / uScale + vec2(uTime * 0.3, 0.0));
            return vec4(mix(vec3(0.08, 0.12, 0.3), vec3(0.95, 0.75, 0.9), smoothstep(0.25, 0.8, v)), 1.0);
        }`,
    ),
    uniforms: { uScale: 90 },
    fallback: "#7a6a9c",
});

const { marble } = await loadAssets({ marble: "marble.frag" }, { baseUrl: "../../shaders-demo/" });
const marbled = shader({ fragment: resolveIncludes(marble), uniforms: { uScale: 170 }, fallback: "#b98a63" });

const panels = [
    { label: "valueNoise(p)", paint: value },
    { label: "fbm(p)", paint: clouds },
    { label: "palette(veins(p)): marble.frag", paint: marbled },
];

createSketch({
    background: "#10141c",

    update(_dt, s) {
        s.camera.zoom = Math.min(s.width / 780, s.height / 320, 2);
    },

    draw(g) {
        g.textSize(15).textAlign("center", "top");

        panels.forEach(({ label, paint }, i) => {
            const x = (i - 1) * 240;
            g.noStroke()
                .fill(paint)
                .rect(x - 100, -100, 200, 200, 18);
            g.fill("#d6e6f5").text(label, x, -116);
        });
    },
});

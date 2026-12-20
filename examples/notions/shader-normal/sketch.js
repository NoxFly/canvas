/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Shader normal: next to its paint(), a shader paint can define vec3 normal(vec2 uv, vec2 world), the way each of its
// pixels faces (x along uv.x, y along uv.y, z toward you). The lights of lighting() that have a height then light it in
// relief, as an image with a normal map. Here the height of the ridges is a function of the shader, and the normal is
// its slope, measured on both sides of the pixel. The lights need the WebGL renderer: with Canvas2D the rectangle is
// drawn with the fallback color.
import { createSketch, shader } from "@noxfly/canvas";
import { lighting } from "@noxfly/canvas/webgl";

const WIDTH = 420;
const HEIGHT = 240;

const ridges = shader({
    fragment: `
        // the height of the ridges at p, in units from the lower-left corner of the shape: waves that wander a little
        float height(vec2 p) {
            float wave = p.x / uSpacing + 0.6 * sin(p.y * 0.025);
            return uDepth * (0.5 - 0.5 * cos(wave * 6.2831853));
        }

        vec4 paint(vec2 uv, vec2 world) {
            float h = height(uv * uSize) / uDepth;
            return vec4(mix(vec3(0.33, 0.18, 0.1), vec3(0.8, 0.55, 0.32), h), 1.0);
        }

        // the slope of the height across (x) and along (y) the shape, half a unit on each side of the pixel
        vec3 normal(vec2 uv, vec2 world) {
            vec2 p = uv * uSize;
            vec2 e = vec2(0.5, 0.0);
            float dx = height(p + e.xy) - height(p - e.xy);
            float dy = height(p + e.yx) - height(p - e.yx);
            return vec3(-dx, -dy, 2.0 * e.x);
        }`,
    uniforms: { uSize: [WIDTH, HEIGHT], uSpacing: 30, uDepth: 8 },
    fallback: "#8a5a36",
});

const lights = lighting({ ambient: "#2a2f45" });
const lamp = lights.add({ x: 0, y: 0, radius: 520, color: "#ffe2b0", height: 80, specular: 0.4, shininess: 20 });
let time = 0;

createSketch({
    background: "#1c2133",
    plugins: [lights],

    update(dt, s) {
        time += dt;
        s.camera.zoom = Math.min(s.width / 560, s.height / 380, 2);
        // the light turns round the rectangle, above it
        lamp.x = Math.cos(time * 0.8) * 230;
        lamp.y = Math.sin(time * 0.8) * 140;
    },

    draw(g) {
        g.noStroke()
            .fill(ridges)
            .rect(-WIDTH / 2, -HEIGHT / 2, WIDTH, HEIGHT);
        g.fill("#fff6dc").circle(lamp.x, lamp.y, 6);
    },

    // the label is not lit: drawn over the picture, on the screen
    drawHud(g, s) {
        g.noStroke().fill("#d6e6f5").textSize(16).textAlign("center", "top");
        g.text("vec3 normal(vec2 uv, vec2 world)", s.width / 2, 14);

        if (s.renderer.kind !== "webgl") {
            const below = s.camera.worldToScreen(0, -HEIGHT / 2 - 16);
            g.fill("#8892a8")
                .textSize(13)
                .textAlign("center", "top")
                .text("Canvas2D: no lights (WebGL2 only)", below.x, below.y);
        }
    },
});

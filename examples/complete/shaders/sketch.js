/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Shaders: a fragment shader is a paint, like a gradient. `fill(water)` paints any shape with it; the shader
// only writes `vec4 paint(vec2 uv, vec2 world)`. Here, animated water (world space, `uTime`), a plasma in a
// circle, striped hexagons whose stripes are uniforms, a stroke painted by a shader, bubbles that are World
// entities with a shader fill, and a floor lit around the mouse (the mouse is a uniform, set every frame).
// The WebGL2 renderer runs the shaders; Canvas2D paints their `fallback` color.
// mouse: light · click: more bubbles · ↑ / ↓: stripes
import { createSketch, random, shader } from "@noxfly/canvas";
import { webgl } from "@noxfly/canvas/webgl";
import { createWorld, Transform, Velocity } from "@noxfly/canvas/world";

const floor = shader({
    fragment: `
        vec4 paint(vec2 uv, vec2 world) {
            float d = distance(world, uMouse);
            float light = smoothstep(220.0, 0.0, d);
            vec2 cell = abs(fract(world / 40.0) - 0.5);
            float line = smoothstep(0.46, 0.5, max(cell.x, cell.y));
            vec3 warm = vec3(1.0, 0.82, 0.45);
            return vec4(vec3(0.05, 0.08, 0.12) + warm * light * (0.12 + 0.55 * line), 1.0);
        }`,
    uniforms: { uMouse: [0, 0] },
    fallback: "#0d141f",
});

const water = shader({
    fragment: `
        vec4 paint(vec2 uv, vec2 world) {
            float ripple = sin(world.x * 0.04 + uTime * 1.6) * 0.03 + sin(world.x * 0.09 - uTime * 2.3) * 0.015;
            // 0 at the surface, 1 at the bottom
            float depth = clamp(1.0 - uv.y + ripple, 0.0, 1.0);
            vec3 color = mix(vec3(0.3, 0.78, 0.94), vec3(0.04, 0.14, 0.45), depth);
            float crest = smoothstep(0.07, 0.0, depth);
            return vec4(color + crest * 0.45, 0.92);
        }`,
    fallback: "#2f7fd0",
});

const plasma = shader({
    fragment: `
        vec4 paint(vec2 uv, vec2 world) {
            vec2 p = uv * 6.0;
            float v = sin(p.x + uTime) + sin(p.y * 1.3 - uTime * 1.2);
            v += sin((p.x + p.y) * 0.8 + uTime * 0.7) + sin(length(p - 3.0) * 2.0 - uTime * 1.5);
            return vec4(0.5 + 0.5 * sin(vec3(0.0, 2.1, 4.2) + v), 1.0);
        }`,
    fallback: "#b5179e",
});

const stripes = shader({
    fragment: `
        vec4 paint(vec2 uv, vec2 world) {
            float band = step(0.5, fract((uv.x + uv.y) * uStripes + uTime * 0.3));
            return vec4(mix(uColorA, uColorB, band), 1.0);
        }`,
    uniforms: { uStripes: 6, uColorA: [1, 0.82, 0.4], uColorB: [0.9, 0.2, 0.45] },
    fallback: "#f0c05a",
});

const rainbow = shader({
    fragment: `
        vec4 paint(vec2 uv, vec2 world) {
            return vec4(0.5 + 0.5 * cos(vec3(0.0, 2.1, 4.2) + world.x * 0.03 + uTime * 2.0), 1.0);
        }`,
    fallback: "#e6edf3",
});

const glow = shader({
    fragment: `
        vec4 paint(vec2 uv, vec2 world) {
            float d = length(uv - 0.5) * 2.0;
            return vec4(0.85, 0.97, 1.0, smoothstep(1.0, 0.15, d) * 0.85);
        }`,
    fallback: "rgba(200, 240, 255, 0.5)",
});

const world = createWorld({ capacity: 1024 });
const bubbles = world.query([Transform, Velocity]);
let height = 600;

function spawnBubble(x, y) {
    world.spawn({
        x,
        y,
        velocity: { x: random(-8, 8), y: random(25, 70) },
        shape: { type: "circle", radius: random(6, 16) },
        fill: glow,
    });
}

world.addSystem(() => {
    const t = world.fields(Transform);

    for (let i = 0; i < bubbles.count; i++) {
        const e = bubbles.entities[i];

        if (t.y[e] > height / 2) {
            t.y[e] = -height / 2;
            t.prevY[e] = t.y[e];
        }
    }
});

createSketch({
    renderer: webgl(),
    background: "#0d141f",

    setup(s) {
        height = s.height;

        for (let i = 0; i < 30; i++) {
            spawnBubble(random(-s.width / 2, s.width / 2), random(-s.height / 2, s.height / 2));
        }

        s.input.on("click", e => {
            for (let i = 0; i < 6; i++) {
                spawnBubble(e.world.x + random(-20, 20), e.world.y + random(-20, 20));
            }
        });
    },

    resizeEnd(_w, h) {
        height = h;
    },

    update(dt, s) {
        world.step(dt);
        floor.uniforms.uMouse = [s.input.pointer.world.x, s.input.pointer.world.y];

        if (s.input.justPressed("ArrowUp")) {
            stripes.uniforms.uStripes = Math.min(stripes.uniforms.uStripes + 2, 20);
        } else if (s.input.justPressed("ArrowDown")) {
            stripes.uniforms.uStripes = Math.max(stripes.uniforms.uStripes - 2, 2);
        }
    },

    draw(g, alpha, camera) {
        const w = g.width;
        const h = g.height;
        g.noStroke()
            .fill(floor)
            .rect(-w / 2, -h / 2, w, h);

        g.noStroke()
            .fill(plasma)
            .circle(-w / 4, h / 8, Math.min(w, h) / 6);

        g.stroke(rainbow)
            .strokeWeight(8)
            .fill(stripes)
            .polygon(hexagon(w / 4, h / 8, Math.min(w, h) / 6));

        g.noStroke()
            .fill(water)
            .rect(-w / 2, -h / 2, w, h * 0.3);
        world.draw(g, alpha, camera);
    },

    drawHud(g, s) {
        g.noStroke().fill("#e6edf3").textSize(15).textAlign("left", "top");
        g.text(`${s.renderer.kind === "webgl" ? "WebGL2" : "Canvas2D: the fallback colors"}`, 12, 12);
        g.fill("#8b98a8").textSize(13);
        g.text("mouse: light · click: bubbles · ↑ / ↓: stripes", 12, 34);
    },
});

function hexagon(cx, cy, radius) {
    const points = [];

    for (let i = 0; i < 6; i++) {
        const angle = (i / 6) * Math.PI * 2;
        points.push(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
    }

    return points;
}

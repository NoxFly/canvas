/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Post-processing: the WebGL renderer draws the world into an image, then turns it into the one on the canvas
// with effects: bloom, blur, vignette, color grading, chromatic aberration, pixelate, CRT, and one of our own
// (a wobble written in a few lines of GLSL). The HUD is drawn after them: its text stays sharp. Each effect is
// switched on and off between frames, and its uniforms change while it runs.
// B bloom · L blur · V vignette · G grading · C chromatic aberration · P pixelate · R CRT · W wobble · ↑ / ↓: bloom
import { createSketch, random } from "@noxfly/canvas";
import {
    bloom,
    blur,
    chromaticAberration,
    colorGrading,
    crt,
    effect,
    pixelate,
    vignette,
    webgl,
} from "@noxfly/canvas/webgl";
import { createWorld, Transform, Velocity } from "@noxfly/canvas/world";

const glow = bloom({ threshold: 0.55, intensity: 1, radius: 12 });

const wobble = effect({
    fragment: `
        vec4 effect(vec2 uv) {
            vec2 shift = vec2(sin(uv.y * 24.0 + uTime * 3.0), cos(uv.x * 24.0 + uTime * 2.0)) * uAmount * uTexel;
            return texture(uScene, uv + shift);
        }`,
    uniforms: { uAmount: 6 },
});

// the order is the one of the passes: the glow comes first, the screen look last
const effects = [
    { key: "b", name: "bloom", effect: glow, on: true },
    { key: "l", name: "blur", effect: blur({ radius: 3 }), on: false },
    { key: "w", name: "wobble", effect: wobble, on: false },
    {
        key: "g",
        name: "color grading",
        effect: colorGrading({ contrast: 1.15, saturation: 1.3, tint: [1, 0.95, 0.9] }),
        on: false,
    },
    { key: "c", name: "chromatic aberration", effect: chromaticAberration({ amount: 4 }), on: false },
    { key: "p", name: "pixelate", effect: pixelate({ size: 5 }), on: false },
    { key: "r", name: "CRT", effect: crt(), on: false },
    { key: "v", name: "vignette", effect: vignette({ intensity: 0.6 }), on: true },
];

for (const entry of effects) {
    entry.effect.enabled = entry.on;
}

const world = createWorld({ capacity: 512 });
const movers = world.query([Transform, Velocity]);
const COLORS = ["#ff2e63", "#08d9d6", "#ffd166", "#b5179e", "#6bff6b", "#4895ef"];
let halfWidth = 450;
let halfHeight = 300;

function fill() {
    world.clear();

    for (let i = 0; i < 60; i++) {
        const color = COLORS[i % COLORS.length];
        const speed = random(40, 140);
        const angle = random(Math.PI * 2);
        world.spawn({
            x: random(-halfWidth, halfWidth),
            y: random(-halfHeight, halfHeight),
            velocity: { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed },
            shape: i % 4 === 0 ? { type: "rect", width: 36, height: 36 } : { type: "circle", radius: random(6, 22) },
            fill: color,
            ...(i % 3 === 0 ? { stroke: "#ffffff", lineWidth: 2 } : {}),
        });
    }
}

world.addSystem(dt => {
    const t = world.fields(Transform);
    const v = world.fields(Velocity);

    for (let i = 0; i < movers.count; i++) {
        const e = movers.entities[i];
        t.prevX[e] = t.x[e];
        t.prevY[e] = t.y[e];
        t.x[e] += v.x[e] * dt;
        t.y[e] += v.y[e] * dt;

        if (t.x[e] < -halfWidth || t.x[e] > halfWidth) {
            v.x[e] = -v.x[e];
        }

        if (t.y[e] < -halfHeight || t.y[e] > halfHeight) {
            v.y[e] = -v.y[e];
        }
    }
});

createSketch({
    renderer: webgl({ effects: effects.map(entry => entry.effect) }),
    background: "#0b0f1a",

    setup(s) {
        halfWidth = s.width / 2;
        halfHeight = s.height / 2;
        fill();
    },

    resizeEnd(w, h) {
        halfWidth = w / 2;
        halfHeight = h / 2;
    },

    update(dt, s) {
        world.step(dt);

        for (const entry of effects) {
            if (s.input.justPressed(entry.key)) {
                entry.effect.enabled = !entry.effect.enabled;
            }
        }

        if (s.input.justPressed("ArrowUp")) {
            glow.uniforms.uIntensity = Math.min(glow.uniforms.uIntensity + 0.25, 3);
        } else if (s.input.justPressed("ArrowDown")) {
            glow.uniforms.uIntensity = Math.max(glow.uniforms.uIntensity - 0.25, 0);
        }
    },

    draw(g, alpha, camera) {
        world.draw(g, alpha, camera);
        g.noFill()
            .stroke("#ffffff")
            .strokeWeight(2)
            .rect(-halfWidth + 20, -halfHeight + 20, halfWidth * 2 - 40, halfHeight * 2 - 40);
        g.noStroke().fill("#e6edf3").textSize(44).textAlign("center", "middle").text("Post-processing", 0, 0);
    },

    drawHud(g, s) {
        g.noStroke().textSize(15).textAlign("left", "top");
        g.fill("#e6edf3").text(s.renderer.kind === "webgl" ? "WebGL2" : "Canvas2D: no effects", 12, 12);
        g.textSize(13);
        let y = 36;

        for (const entry of effects) {
            g.fill(entry.effect.enabled ? "#ffd166" : "#5c6773");
            g.text(`${entry.key.toUpperCase()}  ${entry.name}`, 12, y);
            y += 18;
        }

        g.fill("#8b98a8").text(`bloom ${glow.uniforms.uIntensity.toFixed(2)} (↑ / ↓)`, 12, y + 6);
    },
});

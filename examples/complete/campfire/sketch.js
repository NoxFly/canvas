/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// A campfire on a snowy night, made of four emitters of @noxfly/canvas/particles, each a description in data:
// smoke (soft, growing, normal blending, slow turbulence), flames (soft particles added up, a gradient over their
// life, pulled to a point above the logs), embers (sparks stretched along their speed, carried by turbulence) and
// snow over the whole scene (prewarm: it is already falling at the start). Space: a gust of wind · F3: stats.
import { createSketch, debugPlugin, Random } from "@noxfly/canvas";
import { createParticles } from "@noxfly/canvas/particles";

const GROUND = -170;
const random = new Random(12);
const particles = createParticles();
let gust = 0;
let wind = 0;
/** A callback per particle (CPU only): the wind pushes what is light. */
const blown = {
    onUpdate(particle, dt) {
        particle.vx += wind * dt;
    },
};

particles.add(
    {
        max: 120,
        rate: 16,
        seed: 1,
        life: [3.5, 5],
        prewarm: 5,
        zone: { type: "circle", radius: 18 },
        speed: [35, 60],
        spread: 0.3,
        size: { from: 40, to: 170 },
        softness: 1,
        color: ["#6d6a72", "#3b3a44"],
        alpha: {
            keys: [
                [0, 0],
                [0.15, 0.45],
                [1, 0],
            ],
        },
        forces: [{ type: "turbulence", strength: 40, scale: 140, speed: 0.4 }],
    },
    { x: 0, y: GROUND + 110, ...blown },
);

const flames = particles.add(
    {
        max: 600,
        rate: 130,
        life: [0.5, 0.95],
        prewarm: 1,
        seed: 3,
        zone: { type: "line", length: 70 },
        speed: [50, 110],
        spread: 0.5,
        size: { from: 40, to: 6, easing: "inQuad" },
        softness: 1,
        color: {
            keys: [
                [0, "#ffe9a8"],
                [0.25, "#ff9a3c"],
                [0.6, "#d8401a"],
                [1, "#40080000"],
            ],
        },
        alpha: 0.45,
        blend: "add",
        forces: [
            { type: "attract", x: 0, y: 110, strength: 140 },
            { type: "turbulence", strength: 220, scale: 45, speed: 2.5 },
        ],
    },
    { x: 0, y: GROUND + 22 },
);

const embers = particles.add(
    {
        max: 200,
        rate: 22,
        life: [1.4, 2.6],
        prewarm: 2,
        zone: { type: "line", length: 60 },
        speed: [90, 190],
        spread: 0.7,
        drag: 0.7,
        gravity: { x: 0, y: 25 },
        size: { from: 3, to: 0.8 },
        color: ["#fff3b8", "#ffa040", "#ff3a0800"],
        shape: "spark",
        stretch: 0.05,
        softness: 0.4,
        blend: "add",
        forces: [{ type: "turbulence", strength: 320, scale: 70, speed: 1.5 }],
    },
    { x: 0, y: GROUND + 30 },
);

particles.add(
    {
        max: 900,
        rate: 80,
        life: [9, 11],
        prewarm: 11,
        zone: { type: "rect", width: 2000, height: 10 },
        speed: [30, 55],
        direction: -Math.PI / 2,
        spread: 0.3,
        size: [2.5, 6],
        softness: 0.7,
        color: "#f4f8ffdd",
        alpha: {
            keys: [
                [0, 0],
                [0.05, 1],
                [0.92, 1],
                [1, 0],
            ],
        },
        forces: [{ type: "turbulence", strength: 22, scale: 220, speed: 0.3 }],
    },
    { x: 0, y: 440, ...blown },
);

/** Pines on two rows: the far ones lighter, in the mist. */
const pines = Array.from({ length: 46 }, (_, i) => {
    const far = i % 2 === 0;
    return {
        x: random.float(-1100, 1100),
        height: far ? random.float(120, 220) : random.float(200, 330),
        far,
    };
}).sort((a, b) => Number(b.far) - Number(a.far));

const stones = Array.from({ length: 9 }, (_, i) => {
    const angle = Math.PI + (i / 8) * Math.PI;
    return { x: Math.cos(angle) * 70, y: GROUND + 6 + Math.sin(angle) * 14, radius: random.float(9, 13) };
});

createSketch({
    background: "#070a14",
    plugins: [particles, debugPlugin({ visible: false })],

    update(dt, s) {
        s.camera.zoom = s.height / 760;

        if (s.input.justPressed("Space")) {
            gust = 1;
        }

        gust = Math.max(0, gust - dt * 0.5);
        wind = 8 + gust * 260;
        flames.rotation = -gust * 0.5;
        embers.rotation = -gust * 0.8;
    },

    draw(g, _alpha, _camera, s) {
        const sky = g.linearGradient(0, GROUND, 0, 460, [
            [0, "#1b2340"],
            [1, "#05070f"],
        ]);
        g.noStroke().fill(sky).rect(-1200, GROUND, 2400, 700);

        const moon = g.radialGradient(380, 300, 0, 380, 300, 140, [
            [0, "#f3f0dc"],
            [0.18, "#e8e4cc"],
            [0.2, "#9aa6c855"],
            [1, "#9aa6c800"],
        ]);
        g.fill(moon).circle(380, 300, 140);

        for (const { x, height, far } of pines) {
            const base = far ? GROUND + 30 : GROUND;
            const color = far ? "#141b30" : "#0a0e1a";
            g.fill(color);

            for (let k = 0; k < 4; k++) {
                const width = (height / 3) * (1 - k * 0.18);
                const y = base + k * height * 0.2;
                g.triangle(x - width, y, x + width, y, x, y + height * 0.42);
            }
        }

        const snowfield = g.linearGradient(0, GROUND, 0, GROUND - 260, [
            [0, "#b8c4de"],
            [1, "#56607e"],
        ]);
        g.fill(snowfield).rect(-1200, GROUND - 400, 2400, 400);

        // the light of the fire on the snow, flickering
        const flicker = 0.75 + 0.15 * Math.sin(s.time * 13) + 0.1 * Math.sin(s.time * 31);
        const glow = g.radialGradient(0, GROUND, 0, 0, GROUND, 420, [
            [0, `rgba(255, 150, 60, ${0.55 * flicker})`],
            [1, "rgba(255, 120, 40, 0)"],
        ]);
        g.push().blendMode("lighter").fill(glow).circle(0, GROUND, 420).pop();

        for (const stone of stones) {
            g.fill("#3a3640").circle(stone.x, stone.y, stone.radius);
        }

        g.push().translate(0, GROUND + 10);
        g.fill("#4a2c1a").push().rotate(0.25).rect(-70, -9, 140, 18, 9).pop();
        g.fill("#5c3820").push().rotate(-0.22).rect(-70, -9, 140, 18, 9).pop();
        g.pop();
    },

    drawHud(g) {
        g.fill("#8890a8").textSize(14).textFont("monospace").textAlign("left", "top");
        g.text(`${particles.count} particles · Space: a gust of wind · F3: stats`, 16, 16);
    },
});

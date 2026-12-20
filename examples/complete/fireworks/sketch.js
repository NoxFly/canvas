/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Fireworks over a city, reflected in the river. Each rocket drags a trail: an emitter of sparks moved with
// moveTo(), so its particles are spread along the way, without gaps. At the top, particles.burst() throws a shell:
// an emitter of its own, taken away once its last particle is dead. Three kinds of shells (streaks, rings, golden
// willows), additive blending, drag and gravity. The river shows the same emitters drawn again, flattened.
// Click: a rocket toward the pointer · F3: stats.
import { createSketch, debugPlugin, Random } from "@noxfly/canvas";
import { createParticles } from "@noxfly/canvas/particles";

const HORIZON = -150;
const random = new Random(2026);
// drawn by hand: once in the sky, once flattened in the river
const particles = createParticles({ draw: false });

/** White at the burst, then the color of the shell, darker as it fades out. */
const PALETTES = [
    ["#ff4f7a", "#b0103a00"],
    ["#4fc3ff", "#1b3fd100"],
    ["#9dff5e", "#1f9e3a00"],
    ["#c77dff", "#5a1ca800"],
    ["#ffcf5a", "#ff6a0000"],
].map(([main, fade]) => ({
    keys: [
        [0, "#ffffff"],
        [0.1, main],
        [0.7, main],
        [1, fade],
    ],
}));

const trail = {
    max: 220,
    rate: 260,
    life: [0.35, 0.7],
    speed: [10, 50],
    direction: -Math.PI / 2,
    spread: 0.8,
    gravity: { x: 0, y: -60 },
    size: { from: 3.5, to: 1 },
    color: ["#fff4c0", "#ffb04a", "#ff5a1a00"],
    shape: "spark",
    stretch: 0.06,
    softness: 0.6,
    blend: "add",
};

/** A shell of streaks, a ring, or a golden willow that falls slowly. */
function shell(kind, palette) {
    if (kind === "ring") {
        return {
            max: 120,
            life: [1.1, 1.4],
            speed: 210,
            spread: Math.PI * 2,
            drag: 1.4,
            gravity: { x: 0, y: -90 },
            size: { from: 7, to: 2 },
            color: palette,
            shape: "spark",
            stretch: 0.05,
            softness: 0.8,
            blend: "add",
        };
    }

    if (kind === "willow") {
        return {
            max: 160,
            life: [2.2, 3],
            speed: [80, 240],
            spread: Math.PI * 2,
            drag: 1.8,
            gravity: { x: 0, y: -70 },
            size: { from: 6, to: 1.5 },
            color: ["#fffbe8", "#ffd27a", "#c46a1500"],
            alpha: {
                keys: [
                    [0, 1],
                    [0.7, 0.8],
                    [1, 0],
                ],
            },
            shape: "spark",
            stretch: 0.12,
            softness: 0.5,
            blend: "add",
        };
    }

    return {
        max: 260,
        life: [1, 1.6],
        speed: [60, 280],
        spread: Math.PI * 2,
        drag: 1.2,
        gravity: { x: 0, y: -110 },
        size: { from: 7, to: 1.5 },
        color: palette,
        shape: "spark",
        stretch: 0.07,
        softness: 0.8,
        blend: "add",
    };
}

/** The flash of an explosion: one large soft particle that fades fast. */
const flash = {
    max: 1,
    life: 0.3,
    size: { from: 220, to: 120 },
    color: ["#fff3dc90", "#ffb06a00"],
    softness: 1,
    blend: "add",
};

const rockets = [];
let nextLaunch = 0;

function launch(x, targetX, targetY) {
    const emitter = particles.add(trail, { x, y: HORIZON });
    const fuse = Math.sqrt((2 * (targetY - HORIZON)) / 380);
    rockets.push({ x, y: HORIZON, vx: (targetX - x) / fuse, vy: 380 * fuse, emitter });
}

function explode(rocket) {
    const kinds = ["peony", "peony", "ring", "willow"];
    const kind = random.pick(kinds);
    const palette = random.pick(PALETTES);
    particles.burst(shell(kind, palette), rocket.x, rocket.y);
    particles.burst(flash, rocket.x, rocket.y);
    rocket.emitter.emitting = false;
}

/** Buildings along the river, each with its lit windows. */
const buildings = [];

for (let x = -1400; x < 1400; ) {
    const width = random.float(40, 110);
    const height = random.float(40, 190);
    const windows = [];

    for (let wy = HORIZON + 10; wy < HORIZON + height - 12; wy += 14) {
        for (let wx = x + 8; wx < x + width - 10; wx += 12) {
            if (random.bool(0.28)) {
                windows.push(wx, wy);
            }
        }
    }

    buildings.push({ x, width, height, windows });
    x += width + random.float(-6, 4);
}

const stars = Array.from({ length: 160 }, () => ({
    x: random.float(-1400, 1400),
    y: random.float(HORIZON + 120, 420),
    size: random.float(0.6, 1.8),
    phase: random.float(0, Math.PI * 2),
}));

createSketch({
    background: "#04060d",
    plugins: [particles, debugPlugin({ visible: false })],

    update(dt, s) {
        s.camera.zoom = s.height / 760;

        if (s.time >= nextLaunch) {
            const x = random.float(-500, 500);
            launch(x, x + random.float(-160, 160), random.float(120, 300));
            nextLaunch = s.time + random.float(0.5, 1.3);
        }

        if (s.input.justPressed("Mouse0")) {
            const target = s.input.pointer.world;
            launch(target.x * 0.6, target.x, Math.max(target.y, HORIZON + 80));
        }

        for (const rocket of rockets) {
            if (rocket.emitter.emitting) {
                rocket.vy -= 380 * dt;
                rocket.x += rocket.vx * dt;
                rocket.y += rocket.vy * dt;
                rocket.emitter.moveTo(rocket.x, rocket.y);

                if (rocket.vy <= 0) {
                    explode(rocket);
                }
            }
        }

        // a trail goes on fading after its rocket burst: it goes away once empty
        for (let i = rockets.length - 1; i >= 0; i--) {
            const rocket = rockets[i];

            if (!rocket.emitter.emitting && rocket.emitter.count === 0) {
                particles.remove(rocket.emitter);
                rockets.splice(i, 1);
            }
        }
    },

    draw(g, alpha, _camera, s) {
        const left = -1400;
        const sky = g.linearGradient(0, HORIZON, 0, 450, [
            [0, "#1a1530"],
            [0.35, "#0b0f24"],
            [1, "#03050c"],
        ]);
        g.noStroke().fill(sky).rect(left, HORIZON, 2800, 600);

        for (const star of stars) {
            const twinkle = 0.55 + 0.45 * Math.sin(s.time * 2 + star.phase);
            g.fill(255, 255, 255, twinkle * 0.8).circle(star.x, star.y, star.size);
        }

        particles.draw(g, alpha);

        // the river: dark, then the fireworks again, upside down and flattened
        const water = g.linearGradient(0, HORIZON, 0, HORIZON - 260, [
            [0, "#0d1230"],
            [1, "#020309"],
        ]);
        g.fill(water).rect(left, HORIZON - 400, 2800, 400);
        g.push().translate(0, HORIZON).scale(1, -0.32).translate(0, -HORIZON).alpha(0.45);
        particles.draw(g, alpha);
        g.pop();

        // ripples over the reflection
        for (let i = 0; i < 26; i++) {
            const y = HORIZON - 8 - i * 9 - (i * i) / 3;
            const x = Math.sin(i * 12.9 + s.time * 0.6) * 500;
            g.fill(150, 180, 255, 0.05).rect(x - 160, y, 320, 1.5);
        }

        for (const { x, width, height, windows } of buildings) {
            g.fill("#05070f").rect(x, HORIZON, width, height);

            for (let k = 0; k < windows.length; k += 2) {
                g.fill(255, 205, 120, 0.55).rect(windows[k], windows[k + 1], 4, 6);
            }
        }

        g.fill("#0a0e1f").rect(left, HORIZON - 3, 2800, 3);
    },

    drawHud(g) {
        g.fill("#8890a8").textSize(14).textFont("monospace").textAlign("left", "top");
        g.text(`${particles.count} particles · click: a rocket toward the pointer · F3: stats`, 16, 16);
    },
});

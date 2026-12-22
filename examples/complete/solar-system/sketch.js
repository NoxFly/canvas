/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// A small solar system: each body orbits its parent at its own period (anticlockwise), moons included.
// The camera follows the selected body (camera.follow); cameraControls() adds the rest: drag to pan (which stops the follow),
// wheel or pinch to zoom around the pointer. Click to follow the next body.
import { createSketch, Random, random, TAU, Vec2 } from "@noxfly/canvas";
import { cameraControls } from "@noxfly/canvas/controls";

// radius px, orbit px, period s, color, moons
const SYSTEM = {
    name: "Sun",
    r: 28,
    color: "#ffca28",
    children: [
        { name: "Mercury", r: 4, orbit: 60, period: 4, color: "#b0bec5" },
        { name: "Venus", r: 7, orbit: 95, period: 7, color: "#ffcc80" },
        {
            name: "Earth",
            r: 8,
            orbit: 140,
            period: 11,
            color: "#4fc3f7",
            children: [{ name: "Moon", r: 2.5, orbit: 18, period: 1.6, color: "#ddd" }],
        },
        {
            name: "Mars",
            r: 6,
            orbit: 190,
            period: 18,
            color: "#e57373",
            children: [
                { name: "Phobos", r: 1.5, orbit: 12, period: 0.8, color: "#bbb" },
                { name: "Deimos", r: 1.5, orbit: 18, period: 1.7, color: "#999" },
            ],
        },
        {
            name: "Jupiter",
            r: 18,
            orbit: 290,
            period: 40,
            color: "#d7a86e",
            children: [
                { name: "Io", r: 2.5, orbit: 28, period: 1.2, color: "#fff59d" },
                { name: "Europa", r: 2.5, orbit: 36, period: 2.2, color: "#eee" },
                { name: "Ganymede", r: 3.5, orbit: 46, period: 4, color: "#bcaaa4" },
            ],
        },
        { name: "Saturn", r: 15, orbit: 390, period: 70, color: "#f0d9a0", ring: true },
    ],
};

const bodies = []; // flattened, parents first
let selected = 0;
let t = 0;

function flatten(body, parent) {
    body.parent = parent;
    body.phase = random(TAU);
    body.pos = new Vec2();
    bodies.push(body);

    for (const child of body.children ?? []) {
        flatten(child, body);
    }
}

flatten(SYSTEM, null);

const rng = new Random(7);
const stars = Array.from({ length: 600 }, () => [rng.float(-1500, 1500), rng.float(-1500, 1500), rng.float(0.3, 1.2)]);

createSketch({
    background: "#05060a",
    plugins: [cameraControls({ zoom: { min: 0.3, max: 8 } })],

    setup(s) {
        // the camera reads the followed vector on every frame
        s.camera.follow(bodies[selected].pos);

        s.input.on("click", () => {
            selected = (selected + 1) % bodies.length;
            s.camera.follow(bodies[selected].pos);
        });
    },

    update(dt) {
        t += dt;

        for (const b of bodies) {
            if (!b.parent) {
                continue;
            }

            const angle = b.phase + (TAU * t) / b.period;
            const offsetX = Math.cos(angle) * b.orbit;
            const offsetY = Math.sin(angle) * b.orbit;
            b.pos.set(b.parent.pos).add(offsetX, offsetY);
        }
    },

    draw(g, _alpha, camera) {
        // 1 screen pixel, whatever the zoom
        const px = 1 / camera.zoom;

        g.noStroke().fill("#ffffff99");

        for (const [x, y, r] of stars) {
            g.circle(x, y, r * px);
        }

        // orbits
        g.noFill().strokeWeight(px).stroke("#ffffff1a");

        for (const b of bodies) {
            if (b.parent) {
                g.circle(b.parent.pos.x, b.parent.pos.y, b.orbit);
            }
        }

        for (const b of bodies) {
            if (b.ring) {
                g.noFill().stroke("#f0d9a088").strokeWeight(3);
                g.circle(b.pos.x, b.pos.y, b.r * 1.7);
            }

            g.push().noStroke().fill(b.color);

            if (!b.parent) {
                g.shadow(b.color, 40);
            }

            g.circle(b.pos.x, b.pos.y, b.r).pop();
        }

        // the selection ring
        const s = bodies[selected];
        g.noFill()
            .stroke("#ffffff88")
            .strokeWeight(px)
            .lineDash([4 * px, 4 * px])
            .circle(s.pos.x, s.pos.y, s.r + 6 * px);
    },

    drawHud(g, s) {
        g.noStroke().fill("#ddd").textFont("sans-serif").textSize(16).textAlign("left");
        g.text(bodies[selected].name, 16, 30);
        g.fill("#888").textFont("monospace").textSize(13);
        g.text(`zoom ×${s.camera.zoom.toFixed(2)} · click: next body · drag: pan · wheel: zoom`, 16, 50);
    },
});

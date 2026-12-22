/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// 2D raycasting: rays leave the light (the mouse) in every direction; each one stops at the
// nearest wall it crosses (raySegment). Joined, their ends make the lit area.
// Click for new walls. F3: stats.
import { Color, createSketch, debugPlugin, random, raySegment, TAU, Vec2 } from "@noxfly/canvas";

const RAYS = 720;
const GLOW = Color.hex("#fff3c4");

let walls = [];
const light = new Vec2();
const direction = new Vec2();
const points = new Float32Array(RAYS * 2); // ends of the rays, as x0, y0, x1, y1…

function generate(s) {
    const w = s.width / 2;
    const h = s.height / 2;

    // the borders, then random walls and boxes
    const wall = (ax, ay, bx, by) => walls.push([new Vec2(ax, ay), new Vec2(bx, by)]);
    walls = [];
    wall(-w, -h, w, -h);
    wall(w, -h, w, h);
    wall(w, h, -w, h);
    wall(-w, h, -w, -h);

    for (let i = 0; i < 8; i++) {
        const ax = random(-w, w);
        const ay = random(-h, h);
        const bx = random(-w, w);
        const by = random(-h, h);
        wall(ax, ay, bx, by);
    }

    for (let i = 0; i < 5; i++) {
        const x = random(-w + 50, w - 100);
        const y = random(-h + 50, h - 100);
        const size = random(30, 80);
        const right = x + size;
        const top = y + size;
        wall(x, y, right, y);
        wall(right, y, right, top);
        wall(right, top, x, top);
        wall(x, top, x, y);
    }
}

// casts the rays from the light: no simulation here, the lit area only depends on the pointer
function cast() {
    for (let i = 0; i < RAYS; i++) {
        const a = (i / RAYS) * TAU;
        direction.set(Math.cos(a), Math.sin(a)); // a unit vector: distances in pixels
        let nearest = 2000;

        for (const [wa, wb] of walls) {
            const t = raySegment(light, direction, wa, wb);

            if (t !== null && t > 0 && t < nearest) {
                nearest = t; // 0: the light is on that wall
            }
        }

        points[i * 2] = light.x + direction.x * nearest;
        points[i * 2 + 1] = light.y + direction.y * nearest;
    }
}

createSketch({
    background: "#08090c",
    plugins: [debugPlugin({ visible: false })],

    setup(s) {
        generate(s);
        s.input.on("click", () => generate(s));
    },

    resize(_w, _h, s) {
        generate(s);
    },

    draw(g, _alpha, _camera, s) {
        if (s.input.pointer.over) {
            light.copy(s.input.pointer.world);
        }

        cast();

        // the lit area, with a radial gradient around the light
        const radius = Math.max(s.width, s.height) * 0.6;
        const glow = g.radialGradient(light.x, light.y, 0, light.x, light.y, radius, [
            [0, GLOW],
            [1, GLOW.withAlpha(0)],
        ]);
        g.noStroke().fill(glow).polygon(points);

        // walls
        g.stroke("#90a4ae").strokeWeight(3).lineCap("round");

        for (const [a, b] of walls) {
            g.line(a.x, a.y, b.x, b.y);
        }

        g.noStroke().fill("#fff").circle(light.x, light.y, 5);
    },

    drawHud(g) {
        g.fill("#888").textSize(14).textFont("monospace").textAlign("left", "top");
        g.text(`${RAYS} rays × ${walls.length} walls · move the mouse · click: new walls`, 16, 16);
    },
});

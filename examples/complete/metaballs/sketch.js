/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Metaballs with marching squares. The field f(p) = Σ r² / |p - c|² is sampled on a grid;
// each square of 4 samples becomes one of 16 cases, and the contour f = 1 crosses its edges
// where linear interpolation puts it. Close balls merge. The mouse is a ball too. F3: stats.
import { createSketch, debugPlugin, Path, random, TAU, Vec2 } from "@noxfly/canvas";

const RES = 10; // grid step, px
const balls = [];
const mouse = { pos: new Vec2(), r: 50 };

let cols;
let rows;
let field;

function resize(s) {
    cols = Math.ceil(s.width / RES) + 1;
    rows = Math.ceil(s.height / RES) + 1;
    field = new Float32Array(cols * rows);
}

// samples the field at the grid points, from the bottom-left corner of the canvas
function sample(x0, y0) {
    for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
            const x = x0 + i * RES;
            const y = y0 + j * RES;
            let f = 0;

            for (const b of balls) {
                const dx = x - b.pos.x;
                const dy = y - b.pos.y;
                f += (b.r * b.r) / (dx * dx + dy * dy + 1e-6);
            }

            field[j * cols + i] = f;
        }
    }
}

// where the contour crosses the edge between two samples
function cross(a, b) {
    return (1 - a) / (b - a);
}

createSketch({
    background: "#0b0b12",
    plugins: [debugPlugin({ visible: false })],

    setup(s) {
        resize(s);

        for (let i = 0; i < 8; i++) {
            const x = random(-200, 200);
            const y = random(-150, 150);

            balls.push({
                pos: new Vec2(x, y),
                vel: Vec2.fromAngle(random(TAU), random(60, 140)),
                r: random(30, 70),
            });
        }

        balls.push(mouse);
    },

    resize(_w, _h, s) {
        resize(s);
    },

    update(dt, s) {
        for (const b of balls) {
            if (b === mouse) {
                continue;
            }

            b.pos.add(b.vel.x * dt, b.vel.y * dt);

            if (Math.abs(b.pos.x) > s.width / 2 - b.r) {
                b.vel.x = -Math.sign(b.pos.x) * Math.abs(b.vel.x);
            }

            if (Math.abs(b.pos.y) > s.height / 2 - b.r) {
                b.vel.y = -Math.sign(b.pos.y) * Math.abs(b.vel.y);
            }
        }

        if (s.input.pointer.over) {
            mouse.pos.copy(s.input.pointer.world);
        }
    },

    draw(g, _alpha, _camera, s) {
        const x0 = -s.width / 2;
        const y0 = -s.height / 2;
        sample(x0, y0);

        // the samples inside the blobs, faintly
        g.noStroke().fill("#7fdbff33");

        for (let j = 0; j < rows; j++) {
            for (let i = 0; i < cols; i++) {
                if (field[j * cols + i] >= 1) {
                    const x = x0 + i * RES;
                    const y = y0 + j * RES;
                    g.rect(x - 1, y - 1, 2, 2);
                }
            }
        }

        // marching squares: the contour f = 1, in a single path
        const path = new Path();
        const segment = (p, q) => path.moveTo(p[0], p[1]).lineTo(q[0], q[1]);

        for (let j = 0; j < rows - 1; j++) {
            for (let i = 0; i < cols - 1; i++) {
                // the corners a, b, c, d go around the square, from (x, y) to (x, y + RES)
                const a = field[j * cols + i];
                const b = field[j * cols + i + 1];
                const c = field[(j + 1) * cols + i + 1];
                const d = field[(j + 1) * cols + i];
                // one bit per corner inside the contour: 16 cases
                const index = Number(a >= 1) * 8 + Number(b >= 1) * 4 + Number(c >= 1) * 2 + Number(d >= 1);

                if (index === 0 || index === 15) {
                    continue;
                }

                // where the contour crosses each edge
                const x = x0 + i * RES;
                const y = y0 + j * RES;
                const ab = [x + RES * cross(a, b), y];
                const bc = [x + RES, y + RES * cross(b, c)];
                const dc = [x + RES * cross(d, c), y + RES];
                const ad = [x, y + RES * cross(a, d)];

                switch (index) {
                    case 1:
                    case 14:
                        segment(ad, dc);
                        break;
                    case 2:
                    case 13:
                        segment(dc, bc);
                        break;
                    case 3:
                    case 12:
                        segment(ad, bc);
                        break;
                    case 4:
                    case 11:
                        segment(ab, bc);
                        break;
                    case 6:
                    case 9:
                        segment(ab, dc);
                        break;
                    case 7:
                    case 8:
                        segment(ad, ab);
                        break;
                    case 5: // saddles: two segments
                        segment(ad, ab);
                        segment(dc, bc);
                        break;
                    case 10:
                        segment(ab, bc);
                        segment(ad, dc);
                        break;
                }
            }
        }

        g.noFill().stroke("#7fdbff").strokeWeight(2).path(path);
    },
});

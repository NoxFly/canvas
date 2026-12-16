/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// WebGL benchmark: the same world, drawn at once by Canvas2D (left) and by WebGL2 (right), each on
// its own canvas. One ticker moves the shapes; each panel measures the time it takes to draw them
// (the CPU time of the frame: the calls, the batches, the upload). The WebGL panel keeps the frame
// short as the count rises, where Canvas2D needs one call per shape.
// ↑ / ↓: number of shapes · S: strokes on / off
import { canvas2d, createSketch, createTicker, random } from "@noxfly/canvas";
import { webgl } from "@noxfly/canvas/webgl";
import { createWorld, Shape, Transform, Velocity } from "@noxfly/canvas/world";

const COUNTS = [1000, 5000, 10000, 25000, 50000, 100000];
const COLORS = ["#4cc9f0", "#4895ef", "#4361ee", "#f72585", "#b5179e", "#7209b7", "#ffd166", "#06d6a0"];
const AVERAGE_FRAMES = 60;

const world = createWorld({ capacity: 1 << 17 });
const movers = world.query([Transform, Velocity, Shape]);
let level = 2;
let strokes = false;
let halfWidth = 400;
let halfHeight = 300;

function fill(width, height) {
    world.clear();
    halfWidth = width / 2;
    halfHeight = height / 2;
    const count = COUNTS[level];
    // the shapes cover about a fifth of the panel, whatever their number
    const size = Math.max(1.5, Math.min(12, Math.sqrt((0.2 * width * height) / count)));

    for (let i = 0; i < count; i++) {
        const color = COLORS[i % COLORS.length];
        const x = random(-halfWidth, halfWidth);
        const y = random(-halfHeight, halfHeight);
        const velocity = { x: random(-80, 80), y: random(-80, 80) };
        const stroke = strokes ? { stroke: "#0e141b", lineWidth: 1 } : {};

        if (i % 3 === 0) {
            world.spawn({
                x,
                y,
                velocity,
                shape: { type: "rect", width: size * 1.6, height: size * 1.6 },
                fill: color,
                ...stroke,
            });
        } else {
            world.spawn({ x, y, velocity, shape: { type: "circle", radius: size * 0.8 }, fill: color, ...stroke });
        }
    }
}

/** The time one panel takes to draw the world, averaged over the last frames. */
function createMeter() {
    const times = [];

    return {
        add(ms) {
            times.push(ms);

            if (times.length > AVERAGE_FRAMES) {
                times.shift();
            }
        },
        average() {
            return times.length === 0 ? 0 : times.reduce((a, b) => a + b, 0) / times.length;
        },
        reset() {
            times.length = 0;
        },
    };
}

const ticker = createTicker({
    update(dt) {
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
    },
});

const meters = { flat: createMeter(), gpu: createMeter() };

function panel(container, label, renderer, meter) {
    return createSketch({
        container,
        ticker,
        renderer,
        background: "#0e141b",
        draw(g, alpha, camera) {
            world.draw(g, alpha, camera);
        },
        drawHud(g, s) {
            // the time of the previous frame: it is known once the frame is over
            meter.add(s.drawTime);
            g.noStroke().fill("#e6edf3").textSize(15).textAlign("left", "top");
            const actual = s.renderer.kind === "webgl" ? "WebGL2" : "Canvas2D";
            g.text(`${label} (${actual})`, 12, 12);
            g.fill("#ffd166")
                .textSize(22)
                .text(`${meter.average().toFixed(1)} ms to draw`, 12, 34);
            g.fill("#8b98a8").textSize(13);
            g.text(`${movers.count} shapes · ${s.fps.toFixed(0)} fps · ↑ / ↓: shapes · S: strokes`, 12, 66);
        },
    });
}

const flat = panel("#flat", "Canvas2D", canvas2d(), meters.flat);
panel("#gpu", "WebGL2", webgl(), meters.gpu);

function refill() {
    fill(flat.width, flat.height);
    meters.flat.reset();
    meters.gpu.reset();
}

// one listener: both sketches hear the keyboard
flat.input.on("keydown", e => {
    if (e.key === "ArrowUp" && level < COUNTS.length - 1) {
        level++;
        refill();
    } else if (e.key === "ArrowDown" && level > 0) {
        level--;
        refill();
    } else if (e.key === "s") {
        strokes = !strokes;
        refill();
    }
});

refill();

// read by the automated measurement of the project
window.benchStats = () => ({ count: movers.count, flat: meters.flat.average(), gpu: meters.gpu.average() });

// The Mandelbrot set: c is inside when z → z² + c, from z = 0, stays bounded.
// Each pixel is a value of c, colored by how fast z escapes (smooth iteration count).
// The image is computed into ImageData a few rows per frame, then put on the canvas.
// The imaginary axis points up. Click to zoom in there, right click to zoom out.
import { Color, createSketch, wrap } from "@noxfly/canvas";

const BUDGET = 12; // ms of computing per frame
const PALETTE = Array.from({ length: 256 }, (_, i) =>
    Color.hsl(220 + i * 1.4, 0.75, 0.15 + 0.6 * Math.sin((i / 255) * Math.PI)).toRgb(),
);

let image = null; // device pixels, from the top left
let row = 0;
let center = { x: -0.6, y: 0 };
let scale = 0; // complex units per device pixel
let startedAt = 0;
let renderTime = 0;

const restart = s => {
    image = s.graphics.createImageData(s.canvas.width, s.canvas.height);
    row = 0;
    startedAt = performance.now();
};

const maxIterations = s => Math.round(150 + 60 * Math.log2(3 / (scale * s.canvas.width)));

// pointer (CSS px from the top left) → device px → complex plane, imaginary part up
const toComplex = (s, x, y) => {
    const ratio = s.canvas.width / s.width;
    return {
        x: center.x + (x * ratio - s.canvas.width / 2) * scale,
        y: center.y - (y * ratio - s.canvas.height / 2) * scale,
    };
};

createSketch({
    background: "#000",
    input: { contextMenu: false },
    // no simulation: one update per frame, each with its time budget
    fixedStep: null,

    setup(s) {
        scale = 3.2 / s.canvas.width;
        restart(s);

        s.input.on("click", e => {
            if (e.button === 0) {
                center = toComplex(s, e.x, e.y);
                scale /= 3;
            } else if (e.button === 2) {
                scale = Math.min(scale * 3, 4 / s.canvas.width);
            } else {
                return;
            }

            restart(s);
        });
    },

    resize(_width, _height, s) {
        restart(s);
    },

    update(_dt, s) {
        if (row >= image.height) {
            return;
        }

        const { width: w, height: h, data } = image;
        const limit = maxIterations(s);
        const end = performance.now() + BUDGET;

        for (; row < h && performance.now() < end; row++) {
            const ci = center.y - (row - h / 2) * scale;

            for (let px = 0; px < w; px++) {
                const cr = center.x + (px - w / 2) * scale;
                let zr = 0;
                let zi = 0;
                let n = 0;

                while (zr * zr + zi * zi < 256 && n < limit) {
                    const t = zr * zr - zi * zi + cr;
                    zi = 2 * zr * zi + ci;
                    zr = t;
                    n++;
                }

                const i = (row * w + px) * 4;

                if (n === limit) {
                    data[i] = data[i + 1] = data[i + 2] = 0;
                } else {
                    // smooth count: removes the bands between integer iterations
                    const smooth = n + 1 - Math.log2(Math.log2(zr * zr + zi * zi) / 2);
                    const c = PALETTE[Math.floor(wrap(smooth * 4, 0, 256))];
                    data[i] = c.r;
                    data[i + 1] = c.g;
                    data[i + 2] = c.b;
                }

                data[i + 3] = 255;
            }
        }

        if (row >= h) {
            renderTime = performance.now() - startedAt;
        }
    },

    draw(g) {
        // device pixels from the top left, whatever the transform
        g.updatePixels(image);
    },

    drawHud(g, s) {
        g.noStroke().fill("#000000aa").rect(0, 0, 540, 40);
        g.fill("#ddd").textSize(13).textFont("monospace").textAlign("left", "alphabetic");
        const zoom = 3.2 / (scale * s.canvas.width);
        const status =
            row < image.height ? `${Math.floor((row / image.height) * 100)} %` : `${Math.round(renderTime)} ms`;
        g.text(
            `zoom ×${zoom.toExponential(1)} · ${maxIterations(s)} iterations · ${status} · click / right click`,
            12,
            25,
        );
    },
});

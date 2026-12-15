/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Pixels. createImageData(w, h) gives RGBA bytes (4 per pixel, row by row from the top) to write directly.
// The image goes to a small offscreen canvas, then image() scales it into the world, upright.
// (updatePixels(img, x, y) would write it as is, in device pixels from the top left, without any scaling.)
// Click to toggle the smoothing: smoothing(false) keeps the pixels sharp.
import "@noxfly/canvas/global";

const W = 160;
const H = 100;
const SCALE = 4;

let plasma;
let buffer;
let smooth = false;

window.setup = () => {
    createCanvas(null, null, { background: "#111" });
    textFont("monospace").textSize(14);

    plasma = createImageData(W, H);
    buffer = document.createElement("canvas");
    buffer.width = W;
    buffer.height = H;
};

window.click = () => {
    smooth = !smooth;
};

window.draw = () => {
    const data = plasma.data;

    // a plasma: sums of sines of the position and the time
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const fromCenter = Math.hypot(x - W / 2, y - H / 2);
            const v =
                sin(x * 0.06 + time)
                + sin(y * 0.08 - time * 1.3)
                + sin((x + y) * 0.04 + time * 0.7)
                + sin(fromCenter * 0.1 - time * 2);
            const i = (y * W + x) * 4;

            data[i] = 128 + 127 * sin(v * PI);
            data[i + 1] = 128 + 127 * sin(v * PI + 2);
            data[i + 2] = 128 + 127 * sin(v * PI + 4);
            data[i + 3] = 255;
        }
    }

    buffer.getContext("2d").putImageData(plasma, 0, 0);

    // centered: from its bottom left corner (Y up) to its top right one
    const w = W * SCALE;
    const h = H * SCALE;
    smoothing(smooth).image(buffer, -w / 2, -h / 2, w, h);

    const smoothState = smooth ? "on" : "off";
    noStroke().fill("#888").textAlign("center");
    text(`${W} × ${H} pixels, scaled ×${SCALE}, smoothing ${smoothState} (click)`, 0, -h / 2 - 30);
};

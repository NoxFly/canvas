/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Color filters (@noxfly/canvas/filters): filter() changes the colors of what is drawn next, until pop() or
// noFilter(). Each panel draws the same picture and the same two shapes through one filter; the middle one has none.
// A color filter costs no layer: the colors change as they are drawn (on the CPU with Canvas2D, a picture through
// ctx.filter; a matrix in the shader with WebGL2). Its uniforms can change: hueRotate turns with the time.
import "@noxfly/canvas/global";

const spin = hueRotate(0);
/** [label, filter], row by row from the top; the middle panel has no filter. */
const PANELS = [
    ["grayscale()", grayscale()],
    ["sepia()", sepia()],
    ["saturate(2.5)", saturate(2.5)],
    ["hueRotate(time)", spin],
    ["no filter", null],
    ["invert()", invert()],
    ["brightness(1.5)", brightness(1.5)],
    ["contrast(2)", contrast(2)],
    ['tint("#7fd4ff")', tint("#7fd4ff")],
];

let picture = null;
let ribbon = null;

/** A small landscape at sunset, drawn once into a canvas: the same picture in every panel. */
function landscape() {
    const canvas = document.createElement("canvas");
    canvas.width = 120;
    canvas.height = 84;
    const ctx = canvas.getContext("2d");
    const sky = ctx.createLinearGradient(0, 0, 0, 60);
    sky.addColorStop(0, "#3a2d7a");
    sky.addColorStop(0.6, "#e0607e");
    sky.addColorStop(1, "#ffb86b");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 120, 84);
    ctx.fillStyle = "#ffe066";
    ctx.beginPath();
    ctx.arc(84, 46, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#2d6a4f";
    ctx.beginPath();
    ctx.moveTo(0, 62);
    ctx.lineTo(30, 34);
    ctx.lineTo(58, 60);
    ctx.lineTo(86, 40);
    ctx.lineTo(120, 64);
    ctx.lineTo(120, 84);
    ctx.lineTo(0, 84);
    ctx.fill();
    ctx.fillStyle = "#1d7fbf";
    ctx.fillRect(0, 70, 120, 14);
    return canvas;
}

window.setup = async () => {
    createCanvas(null, null, { background: "#15181d" });
    // a bitmap cannot change: Canvas2D keeps its filtered copy (tint) instead of making it at each frame
    picture = await createImageBitmap(landscape());
    // in the space of a panel: the gradient is shared by all of them
    ribbon = linearGradient(40, 0, 104, 0, [
        [0, "#06d6a0"],
        [1, "#118ab2"],
    ]);
};

window.draw = () => {
    // the uniforms are read by filter(): change them, then call filter() again
    spin.uniforms.uAngle = time;
    const cellWidth = Math.min(width / 3, 300);
    const cellHeight = Math.min(height / 3, 200);

    PANELS.forEach(([name, colors], i) => {
        const x = ((i % 3) - 1) * cellWidth;
        const y = (1 - Math.floor(i / 3)) * cellHeight;
        push().translate(x, y);

        if (colors) {
            filter(colors);
        }

        image(picture, -110, -30, 120, 84);
        noStroke().fill("#e63946").circle(72, 32, 22);
        stroke("#ffffff").strokeWeight(2).fill(ribbon).rect(40, -30, 64, 36, 8);
        pop();

        // after pop(): the label is not filtered
        noStroke().fill("#8b93a1").textFont("monospace").textSize(13).textAlign("center", "middle");
        text(colors ? `filter(${name})` : name, x, y - 52);
    });
};

/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Filters that read their neighbours (@noxfly/canvas/filters): filter() takes them like the color filters, but what
// they filter is drawn into a layer first, then put down through them. The drawings that follow one another under the
// same filter share that layer: the picture, the circle and the ribbon of a panel get one shadow, one outline. Each
// panel draws the same badge under one filter; the first has none. In global mode, blur and pixelate are named
// blurFilter and pixelateFilter (window.blur exists). The glow breathes: its uniforms are read by filter().
import "@noxfly/canvas/global";

const halo = glow({ color: "#ffd166", radius: 8 });
/** [label, filter], row by row from the top. */
const PANELS = [
    ["no filter", null],
    ["blurFilter(3)", blurFilter(3)],
    ['dropShadow({ x: 8, y: -8, color: "#000b" })', dropShadow({ x: 8, y: -8, blur: 6, color: "#000b" })],
    ['glow({ color: "#ffd166" })', halo],
    ['outline({ width: 3, color: "#fff" })', outline({ width: 3, color: "#ffffff" })],
    ["pixelateFilter(6)", pixelateFilter(6)],
];

let picture = null;

/** A small landscape at sunset, drawn once into a canvas: the same picture in every panel. */
function landscape() {
    const canvas = document.createElement("canvas");
    canvas.width = 96;
    canvas.height = 72;
    const ctx = canvas.getContext("2d");
    const sky = ctx.createLinearGradient(0, 0, 0, 50);
    sky.addColorStop(0, "#3a2d7a");
    sky.addColorStop(1, "#ffb86b");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 96, 72);
    ctx.fillStyle = "#ffe066";
    ctx.beginPath();
    ctx.arc(66, 38, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#2d6a4f";
    ctx.beginPath();
    ctx.moveTo(0, 52);
    ctx.lineTo(26, 30);
    ctx.lineTo(48, 50);
    ctx.lineTo(70, 34);
    ctx.lineTo(96, 54);
    ctx.lineTo(96, 72);
    ctx.lineTo(0, 72);
    ctx.fill();
    return canvas;
}

window.setup = async () => {
    createCanvas(null, null, { background: "#2a2f3a" });
    picture = await createImageBitmap(landscape());
};

window.draw = () => {
    halo.uniforms.uStrength = 1.2 + Math.sin(time * 2) * 0.6;
    const cellWidth = Math.min(width / 3, 300);
    const cellHeight = Math.min(height / 2, 230);

    PANELS.forEach(([name, neighbours], i) => {
        const x = ((i % 3) - 1) * cellWidth;
        const y = (0.5 - Math.floor(i / 3)) * cellHeight;
        push().translate(x, y);

        if (neighbours) {
            filter(neighbours);
        }

        image(picture, -84, -40, 96, 72);
        noStroke().fill("#e63946").circle(46, 18, 26);
        stroke("#ffffff").strokeWeight(2).fill("#118ab2").rect(-20, -52, 96, 26, 8);
        pop();

        // after pop(): the label is not filtered
        noStroke().fill("#c3c9d4").textFont("monospace").textSize(12).textAlign("center", "middle");
        text(neighbours ? `filter(${name})` : name, x, y + 78);
    });
};

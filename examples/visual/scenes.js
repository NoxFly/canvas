/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// The scenes of the visual parity test: each is drawn with Canvas2D then with WebGL2, and the two
// images are compared (see visual-test.mjs). Add a scene when the WebGL2 renderer learns a shape.
import { createWorld } from "@noxfly/canvas/world";

/** An image with a different color in each quadrant and a white dot at its top-left: shows the orientation. */
function quadrants(size, hue) {
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    const half = size / 2;
    ctx.fillStyle = `hsl(${hue}, 80%, 55%)`;
    ctx.fillRect(0, 0, half, half);
    ctx.fillStyle = `hsl(${hue + 90}, 80%, 55%)`;
    ctx.fillRect(half, 0, half, half);
    ctx.fillStyle = `hsl(${hue + 180}, 80%, 55%)`;
    ctx.fillRect(0, half, half, half);
    ctx.fillStyle = `hsla(${hue + 270}, 80%, 55%, 0.5)`;
    ctx.fillRect(half, half, half, half);
    ctx.fillStyle = "#fff";
    ctx.fillRect(1, 1, size / 8, size / 8);
    return canvas;
}

/** Ten images, to use more texture units than a batch has. */
const gallery = Array.from({ length: 10 }, (_, i) => quadrants(16, i * 36));

const world = createWorld();

for (let i = 0; i < 40; i++) {
    const angle = (i / 40) * Math.PI * 2;
    world.spawn({
        x: Math.cos(angle) * 100,
        y: Math.sin(angle) * 80,
        rotation: angle,
        shape: i % 2 === 0 ? { type: "circle", radius: 8 + (i % 5) } : { type: "rect", width: 18, height: 10 },
        fill: `hsl(${i * 9}, 70%, 55%)`,
        stroke: i % 3 === 0 ? "#fff" : undefined,
    });
}

/** @type {{ name: string, width?: number, height?: number, yUp?: boolean, draw: (g: any) => void }[]} */
export const scenes = [
    {
        name: "shapes",
        draw(g) {
            g.fill("#e74c3c").stroke("#ecf0f1").strokeWeight(3).circle(-140, 80, 40);
            g.noStroke().fill("#3498db").circle(-60, 80, 30);
            g.noFill().stroke("#f1c40f").strokeWeight(5).circle(20, 80, 30);
            g.fill(46, 204, 113).stroke(0).strokeWeight(2).ellipse(110, 80, 50, 25);
            g.fill("#9b59b6").noStroke().ellipse(-140, -10, 50, 20, 0.6);
            g.fill("#1abc9c").stroke("#fff").strokeWeight(4).rect(-90, -40, 70, 60);
            g.fill("#e67e22").stroke("#fff").strokeWeight(3).rect(0, -40, 70, 60, 14);
            g.fill("#34495e").stroke("#ecf0f1").strokeWeight(2).rect(90, -40, 70, 60, [24, 4, 24, 4]);
            g.fill("#ff5").noStroke().rect(-150, -110, 40, -30);
            g.noFill().stroke("#fff").strokeWeight(1).rect(-90, -130, 60, 40, 8);
        },
    },
    {
        name: "lines",
        draw(g) {
            g.stroke("#ecf0f1");

            for (const [i, cap] of ["butt", "round", "square"].entries()) {
                g.strokeWeight(14).lineCap(cap);
                g.line(-150, 90 - i * 40, -60, 90 - i * 40);
            }

            g.lineCap("round").strokeWeight(6);

            for (let i = 0; i < 12; i++) {
                const angle = (i / 12) * Math.PI * 2;
                g.stroke(`hsl(${i * 30}, 80%, 60%)`);
                g.line(90, 0, 90 + Math.cos(angle) * 60, Math.sin(angle) * 60);
            }

            g.stroke("#fff").strokeWeight(10).lineCap("round").point(-100, -90).point(-60, -90);
            g.strokeWeight(1).lineCap("butt").line(-150, -120, 150, -110);
        },
    },
    {
        name: "alpha-and-blend",
        draw(g) {
            g.noStroke();
            g.alpha(0.5).fill("#e74c3c").circle(-120, 60, 40).fill("#2ecc71").circle(-90, 60, 40);
            g.alpha(1).blendMode("lighter");
            g.fill("#a00").circle(-30, 60, 35).fill("#0a0").circle(0, 60, 35).fill("#00a").circle(-15, 35, 35);
            g.blendMode("source-over").fill("#f1c40f").rect(40, 20, 100, 80);
            g.blendMode("multiply").fill("#3498db").circle(90, 60, 40);
            g.blendMode("screen").fill("#c0392b").circle(60, 60, 25);
            g.blendMode("source-over").fill("#ecf0f1").rect(-140, -100, 120, 50);
            g.blendMode("destination-out").fill("#000").circle(-80, -75, 20);
            g.blendMode("source-over").alpha(0.3).fill("#fff").stroke("#fff").strokeWeight(10).circle(60, -70, 30);
        },
    },
    {
        name: "transforms",
        draw(g) {
            g.noStroke();

            for (let i = 0; i < 8; i++) {
                g.push()
                    .rotate((i / 8) * Math.PI * 2)
                    .translate(70, 0);
                g.fill(`hsl(${i * 45}, 80%, 55%)`).rect(-15, -8, 30, 16, 4);
                g.pop();
            }

            g.push().scale(2, 0.5).fill("#fff").stroke("#e74c3c").strokeWeight(4).circle(-80, -80, 20).pop();
            g.push().translate(100, -80).rotate(0.4).scale(1, 2);
            g.fill("#3498db").stroke("#fff").strokeWeight(3).ellipse(0, 0, 25, 12);
            g.pop();
            g.push().translate(0, -120).rotate(-0.3).stroke("#2ecc71").strokeWeight(8).lineCap("round");
            g.line(-40, 0, 40, 0).pop();
        },
    },
    {
        name: "y-down",
        yUp: false,
        draw(g) {
            g.fill("#e74c3c").stroke("#fff").strokeWeight(3).rect(-120, -90, 80, 50, [20, 0, 20, 0]);
            g.fill("#2ecc71").noStroke().circle(40, -60, 30);
            g.push().rotate(0.5).fill("#3498db").ellipse(0, 40, 50, 20).pop();
            g.stroke("#f1c40f").strokeWeight(6).lineCap("square").line(60, 40, 140, 80);
        },
    },
    {
        name: "clip",
        draw(g) {
            g.noStroke().fill("#444").rect(-150, -110, 300, 220);
            g.push();
            g.renderer.clipRect(-100, -60, 120, 80);
            g.fill("#e74c3c").circle(-60, -20, 60);
            g.fill("#3498db").circle(20, 20, 60);
            g.push();
            g.renderer.clipRect(-50, -30, 60, 40);
            g.fill("#f1c40f").circle(-10, -10, 50);
            g.pop();
            g.pop();
            g.fill("#2ecc71").circle(100, 60, 20);
        },
    },
    {
        name: "images",
        draw(g) {
            const image = gallery[0];
            g.image(image, -150, 60, 64, 64);
            g.alpha(0.5).image(image, -70, 60, 64, 64).alpha(1);
            g.smoothing(false).image(image, 10, 60, 64, 64).smoothing(true);
            g.push().translate(100, 90).rotate(0.5).image(image, -32, -32, 64, 64).pop();
            g.image(image, -150, -62, 32, 32);

            for (let i = 0; i < gallery.length; i++) {
                g.image(gallery[i], -150 + i * 30, -90, 24, 24);
            }

            g.noStroke().fill("#e74c3c").circle(40, -30, 20);
            g.image(gallery[3], 20, -60, 40, 40);
            g.fill("#2ecc71").circle(100, -30, 20);
        },
    },
    {
        name: "world",
        draw(g) {
            world.draw(g, 1);
        },
    },
    {
        name: "pixels",
        draw(g) {
            g.noStroke().fill("#34495e").rect(-150, -110, 300, 220);
            const pixels = g.createImageData(40, 30);

            for (let y = 0; y < 30; y++) {
                for (let x = 0; x < 40; x++) {
                    const i = (y * 40 + x) * 4;
                    pixels.data[i] = x * 6;
                    pixels.data[i + 1] = y * 8;
                    pixels.data[i + 2] = 128;
                    pixels.data[i + 3] = x < 5 ? 128 : 255;
                }
            }

            g.push().translate(30, 30).scale(3).alpha(0.2);
            g.updatePixels(pixels, 20, 20);
            g.pop();
            g.fill("#e74c3c").circle(100, 50, 15);
        },
    },
];

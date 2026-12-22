/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Normal map: normalMap(image, normals) gives an image its relief under the lights of lighting() that have a height.
// The normals are a picture of the same layout whose colors say which way each pixel faces (red: right, green: up,
// blue: toward you). Here they come from the height of the coin (a dome inside a raised rim, a flower in the middle),
// in a few lines. Left: the coin alone, flat under the same light; middle: with its normal map; right: mirrored and
// turned, the relief follows. The lights need the WebGL renderer: with Canvas2D the coins are drawn as they are.
import { createSketch, SpriteSheet } from "@noxfly/canvas";
import { lighting, normalMap } from "@noxfly/canvas/webgl";

/** The coin is 64 units wide, drawn with 2 pixels per unit. */
const SIZE = 64;
const RES = 2;
const PANELS = [
    { x: -270, label: "g.sprite(coin)" },
    { x: 0, label: "normalMap(coin, normals)" },
    { x: 270, label: "flipX + rotation" },
];

/** How much (x, y), from the middle of the coin, is on its flower: 1 inside, 0 outside, a slope of 1.5 units between. */
function flower(x, y) {
    const edge = 9 + 3 * Math.cos(5 * Math.atan2(y, x)) - Math.hypot(x, y);
    const t = Math.min(Math.max(edge / 1.5 + 0.5, 0), 1);
    return t * t * (3 - 2 * t);
}

/** The height of the coin at (x, y) from its middle: a flower on a low dome, a groove, a raised rim. */
function height(x, y) {
    const r = Math.hypot(x, y);

    if (r > 30) {
        return 0;
    }

    if (r > 23) {
        return 2 + 3 * Math.sin(((r - 23) / 7) * Math.PI);
    }

    return 2 + 2 * (1 - (r / 23) ** 2) + 2 * flower(x, y);
}

/** A picture of the coin whose color at each pixel is `color(x, y)`, from its middle, in units: [r, g, b, a]. */
function picture(color) {
    const side = SIZE * RES;
    const canvas = document.createElement("canvas");
    canvas.width = side;
    canvas.height = side;
    const ctx = canvas.getContext("2d");
    const pixels = ctx.createImageData(side, side);

    for (let i = 0; i < side * side; i++) {
        const x = ((i % side) + 0.5) / RES - SIZE / 2;
        const y = (Math.floor(i / side) + 0.5) / RES - SIZE / 2;
        pixels.data.set(color(x, y), i * 4);
    }

    ctx.putImageData(pixels, 0, 0);
    return canvas;
}

/** The gold of the coin, with a smooth edge: its relief only shows under the light. */
function gold(x, y) {
    const edge = Math.min(Math.max((30 - Math.hypot(x, y)) * RES + 0.5, 0), 1);
    const t = flower(x, y);
    return [232 + 20 * t, 176 + 38 * t, 58 + 52 * t, edge * 255];
}

/** Its normal: the slope of the height between its neighbours (y goes down the picture, the normal up). */
function normal(x, y) {
    const step = 0.5;
    const dx = (height(x + step, y) - height(x - step, y)) / (2 * step);
    const dy = (height(x, y + step) - height(x, y - step)) / (2 * step);
    const length = Math.hypot(dx, dy, 1);
    return [(-dx / length + 1) * 127.5, (dy / length + 1) * 127.5, (1 / length + 1) * 127.5, 255];
}

// two sheets of the same picture: the first stays flat, the second gets the normal map
const frame = { frameWidth: SIZE * RES, frameHeight: SIZE * RES };
const flat = SpriteSheet.grid(picture(gold), frame);
const coin = SpriteSheet.grid(picture(gold), frame);
normalMap(coin, picture(normal));

const lights = lighting({ ambient: "#2a2f45" });
const lamps = PANELS.map(() =>
    lights.add({ x: 0, y: 0, radius: 420, color: "#ffe2b0", height: 70, specular: 0.6, shininess: 24 }),
);
let time = 0;

createSketch({
    background: "#1c2133",
    plugins: [lights],

    update(dt, s) {
        time += dt;
        s.camera.zoom = Math.min(s.width / 860, s.height / 380, 2);

        // each light turns round its coin, above it
        lamps.forEach((lamp, i) => {
            lamp.x = PANELS[i].x + Math.cos(time * 0.9) * 120;
            lamp.y = Math.sin(time * 0.9) * 120;
        });
    },

    draw(g) {
        const scale = 3 / RES;
        g.sprite(flat, 0, PANELS[0].x, 0, { scale });
        g.sprite(coin, 0, PANELS[1].x, 0, { scale });
        g.sprite(coin, 0, PANELS[2].x, 0, { scale, flipX: true, rotation: time * 0.6 });
        g.noStroke().fill("#fff6dc");

        for (const lamp of lamps) {
            g.circle(lamp.x, lamp.y, 6);
        }
    },

    // the labels are not lit: drawn over the picture, on the screen
    drawHud(g, s) {
        g.noStroke().fill("#d6e6f5").textSize(16).textAlign("center", "bottom");

        for (const panel of PANELS) {
            const at = s.camera.worldToScreen(panel.x, 140);
            g.text(panel.label, at.x, at.y);
        }

        if (s.renderer.kind !== "webgl") {
            const at = s.camera.worldToScreen(0, -150);
            g.fill("#8892a8")
                .textSize(13)
                .textAlign("center", "top")
                .text("Canvas2D: no lights (WebGL2 only)", at.x, at.y);
        }
    },
});

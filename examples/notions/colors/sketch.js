/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Color: one class for every format. Channels are floats in [0, 1] inside,
// the factories take the usual units. fill() / stroke() accept a Color or a CSS string.
import "@noxfly/canvas/global";

const W = 420;
const ROW = 70;

const from = Color.hex("#4fc3f7");
const to = Color.parse("rgb(255 87 34)");
const tmp = new Color();

const rows = [
    // hue wheel: Color.hsl(degrees, saturation, lightness)
    ["Color.hsl(h, 0.8, 0.55)", t => Color.hsl(t * 360, 0.8, 0.55)],
    // interpolation in sRGB, written into a reused color
    ["from.clone().lerp(to, t)", t => tmp.copy(from).lerp(to, t)],
    // HSL lightness
    [
        "lighten / darken",
        t => {
            if (t < 0.5) {
                return from.clone().darken(0.5 - t);
            }

            return from.clone().lighten(t - 0.5);
        },
    ],
    // alpha: toCss() gives rgba() once the color is not opaque
    ["withAlpha(t)", t => from.withAlpha(t)],
];

window.setup = () => {
    createCanvas(null, null, { background: "#111" });
};

window.draw = () => {
    // Y goes up: the first row is at the top, the next ones below
    const top = (rows.length * ROW) / 2;
    const steps = 24;

    textSize(14).textFont("monospace").textAlign("left");
    noStroke();

    rows.forEach(([label, colorAt], r) => {
        const y = top - r * ROW;

        // checkerboard behind, to see the alpha
        for (let i = 0; i < steps; i++) {
            const shade = (i + r) % 2 ? "#333" : "#222";
            const x = -W / 2 + (i * W) / steps;
            fill(shade);
            rect(x, y - 50, W / steps, 30);
        }

        for (let i = 0; i < steps; i++) {
            const x = -W / 2 + (i * W) / steps;
            fill(colorAt(i / (steps - 1)));
            rect(x, y - 50, W / steps + 0.5, 30);
        }

        fill("#888").text(label, -W / 2, y - 12);
    });

    // the color under the mouse, in every format
    const along = (mouseX + W / 2) / W;
    const t = clamp(along, 0, 1);
    const c = Color.hsl(t * 360, 0.8, 0.55);
    const y = top - rows.length * ROW - 10;

    // two decimals are enough to read the channels
    const hsl = JSON.stringify(c.toHsl(), (_, v) => {
        if (typeof v !== "number") {
            return v;
        }

        return round(v * 100) / 100;
    });

    const textX = -W / 2 + 56;
    fill(c).rect(-W / 2, y - 40, 40, 40, 6);
    fill("#ddd");
    text(`toHex() ${c.toHex()}`, textX, y - 14);
    text(`toHsl() ${hsl}`, textX, y - 34);
    fill("#888").text("move the mouse horizontally", -W / 2, y - 64);
};

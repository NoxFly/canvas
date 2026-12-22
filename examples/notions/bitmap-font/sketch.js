/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Bitmap fonts (@noxfly/canvas/text). loadFont() reads a BMFont file and its page: each glyph is a rectangle of the
// picture, sharp at a whole multiple of the size of the font (8 pixels for Nox Pixel, made for these examples, CC0).
// Kerning moves pairs closer (AV, Te); what the font has no glyph for (a capital with an accent, an emoji) is drawn
// with the fallback CSS font. [icon=coin] puts a frame of a sprite sheet in the line, as high as the text.
import "@noxfly/canvas/global";

const PHRASE = "The quick brown fox jumps over the lazy dog.";

let rows = [];

window.setup = async () => {
    createCanvas(null, null, { background: "#1a1c2c" });
    const pixel = await loadFont("../../fonts/nox-pixel.fnt");
    const { icons } = await loadAssets({ icons: "../../fonts/nox-icons.json" });
    const block = (text, options) => textBlock(text, { font: pixel, align: "center", ...options });

    rows = [
        ["size: 8", block(PHRASE, { size: 8 })],
        ["size: 16", block(PHRASE, { size: 16 })],
        ["size: 24, width: 420", block(PHRASE, { size: 24, width: 420 })],
        [
            '"[icon=coin] 1 250  [icon=heart] 3 / 5  [icon=gem] 12", { icons }',
            block("[icon=coin] [color=#ffcd75]1 250[/color]   [icon=heart] 3 / 5   [icon=gem] 12", { size: 16, icons }),
        ],
        [
            '"AVATAR, Tea… déjà vu! Été 🎉"',
            block("Kerning: AVATAR, Tea… Accents: déjà vu! Fallback: Été 🎉", { size: 16 }),
        ],
    ];
};

const LABEL = 12;
const GAP = 30;

window.draw = () => {
    // the rows centered on the screen, each block under the call that made it
    const heights = rows.map(([, block]) => block.measure().height);
    const total = heights.reduce((sum, height) => sum + LABEL + height + GAP, -GAP);
    let y = round(total / 2);

    rows.forEach(([code, block], index) => {
        noStroke().fill("#7f8794").textFont("monospace").textSize(12).textAlign("center", "top");
        text(code, 0, y);
        y -= LABEL + 6;
        fill("#f4f4f4").text(block, 0, y);
        y -= heights[index] + GAP - 6;
    });
};

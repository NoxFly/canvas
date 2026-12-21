/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Text sharp at any zoom (@noxfly/canvas/text). The same word, zoomed from ×0.5 to ×12, in a CSS font (drawn again
// at each step of the zoom), in an SDF made at run time from that CSS font by BitmapFont.from() (its corners round off
// past ×4 of its size), and in an MSDF made by msdf-atlas-gen (DM Mono, sharp corners). Below, the MSDF with an
// outline and a shadow, made by the field itself. Best seen with ?renderer=webgl; Canvas2D decodes the fields.
import "@noxfly/canvas/global";

const WORD = "Ag&";
const SIZE = 16;
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 12;
/** Seconds of a zoom in and out. */
const PERIOD = 12;

let columns = [];
let title;
let titleCode;

window.setup = async () => {
    createCanvas(null, null, { background: "#14171c" });
    const serif = BitmapFont.from("Georgia, serif", { size: 48, chars: BitmapFont.ASCII });
    const mono = await loadFont("../../fonts/dm-mono-msdf.json");
    const word = font => textBlock(WORD, { font, size: SIZE, align: "center", verticalAlign: "middle" });

    columns = [
        ['font: "Georgia, serif"', "CSS font", word("Georgia, serif")],
        ['font: BitmapFont.from("Georgia, serif")', "SDF made at run time", word(serif)],
        ['font: await loadFont("dm-mono-msdf.json")', "MSDF (msdf-atlas-gen)", word(mono)],
    ];
    title = textBlock("Level 1", {
        font: mono,
        size: 48,
        align: "center",
        verticalAlign: "middle",
        color: "#ffd166",
        outline: { color: "#1d3557", width: 3 },
        shadow: { color: "#000a", blur: 4, offsetX: 4, offsetY: -4 },
    });
    titleCode = 'outline: { color: "#1d3557", width: 3 }, shadow: { color: "#000a", blur: 4, offsetX: 4, offsetY: -4 }';
};

/** A label in monospace, centered on (x, y). */
function label(value, x, y, color = "#7f8794") {
    noStroke().fill(color).textFont("monospace").textSize(12).textAlign("center", "middle");
    text(value, x, y);
}

window.draw = () => {
    // from ×0.5 to ×12 and back, at an even pace on a log scale
    const wave = 0.5 - 0.5 * Math.cos((time / PERIOD) * Math.PI * 2);
    const zoom = ZOOM_MIN * (ZOOM_MAX / ZOOM_MIN) ** wave;
    const columnWidth = width / 3;
    const top = height / 2;
    const middle = top * 0.35;

    columns.forEach(([code, name, block], index) => {
        const x = (index - 1) * columnWidth;
        label(name, x, top - 30, "#c5cad3");
        label(code, x, top - 50);
        push().translate(x, middle).scale(zoom);
        fill("#f4f4f4").text(block, 0, 0);
        pop();
    });

    label(`×${zoom.toFixed(2)}`, 0, top * 0.35 - top * 0.62);
    const bottom = -top * 0.6;
    label(titleCode, 0, bottom + 70);
    fill("#ffffff").text(title, 0, bottom);
};

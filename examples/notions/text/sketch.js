/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Text. textFont(), textSize() and textStyle() set the font; textAlign(horizontal, vertical) places
// the text around (x, y); text() fills it with the current fill(). Text stays upright in the Y-up
// world. measureText() gives the metrics, textWidth() the width; '\n' starts a new line below,
// spaced by textLeading() (1.2 × the size by default).
import "@noxfly/canvas/global";

const WORD = "Typography";

window.setup = () => {
    createCanvas(null, null, { background: "#111" });
};

window.draw = () => {
    // alignments around the same x
    stroke("#333").strokeWeight(1).line(0, 200, 0, 60);
    noStroke().fill("#ddd").textFont("sans-serif").textSize(20);

    ["left", "center", "right"].forEach((align, i) => {
        textAlign(align, "alphabetic");
        text(`textAlign('${align}')`, 0, 170 - i * 45);
    });

    // measureText: the box around a word whose size changes, vertically centered on y = -30
    const size = 40 + 20 * sin(time);
    textFont("Georgia, serif").textSize(size).textAlign("center", "middle");

    const m = measureText(WORD);
    const ascent = m.actualBoundingBoxAscent;
    const descent = m.actualBoundingBoxDescent;
    // Y up: the ascent is above y, the descent below
    const bottom = -30 - descent;
    const boxHeight = ascent + descent;
    noFill()
        .stroke("#4fc3f7")
        .rect(-m.width / 2, bottom, m.width, boxHeight);
    noStroke().fill("#eee").text(WORD, 0, -30);

    textFont("monospace").textSize(14).textAlign("center", "alphabetic").fill("#888");
    text(`measureText('${WORD}').width = ${m.width.toFixed(1)} px`, 0, -100);

    // '\n' splits into lines, each one below the previous on screen
    push().textSize(16).textStyle("bold").textLeading(20).fill("#81c784");
    text("multi-line text:\nevery \\n starts\na new line", 0, -160);
    pop();
};

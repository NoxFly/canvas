/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Effects by character (@noxfly/canvas/text). A tag of the markup moves the characters of its segment: [wave],
// [shake], [rainbow], [fade], with their settings ([wave a=6 f=1]), or an effect of your own named by textEffect()
// and written [fx=name]. reveal: 30 is a typewriter, 30 characters per second. block.update(dt) moves the time of
// the effects and the reveal on: call it in update(). Only the segments with an effect are drawn letter by letter.
import "@noxfly/canvas/global";

let rows = [];
let typewriter;
let wait = 0;

window.setup = () => {
    createCanvas(null, null, { background: "#181a24" });

    // an effect of your own: each character grows and shrinks after the one before
    textEffect("pulse", (glyph, time, params) => {
        glyph.scale = 1 + (params.a ?? 0.25) * Math.sin(time * 6 - glyph.index * 0.6);
    });

    const line = text => textBlock(text, { font: "Georgia, serif", size: 28, align: "center" });
    rows = [
        ['"[wave]…[/wave]"', line("[wave]Hello, traveller![/wave]")],
        ['"[shake a=2]…[/shake]"', line("Beware the [shake a=2][color=#ff6b6b]dragon[/color][/shake]!")],
        ['"[rainbow]…[/rainbow]"', line("[rainbow]A rainbow of letters[/rainbow]")],
        [
            '"[fade d=0.6]…[/fade]", { reveal: 12 }',
            textBlock("[fade d=0.6]Letters that fade in[/fade]", {
                font: "Georgia, serif",
                size: 28,
                align: "center",
                reveal: 12,
            }),
        ],
        ['textEffect("pulse", fn), "[fx=pulse]…[/fx]"', line("[fx=pulse a=0.3]Pulse[/fx] of your own")],
    ];
    typewriter = textBlock(
        "The door creaks open. Something [shake]moves[/shake] in the dark, and a voice whispers: [wave][color=#ffd166]welcome[/color][/wave].",
        { font: "Georgia, serif", size: 20, width: 460, align: "center", reveal: 30, color: "#c9d1e0" },
    );
};

window.update = dt => {
    for (const [, block] of rows) {
        block.update(dt);
    }

    typewriter.update(dt);

    // once shown, each reveal starts again two seconds later
    wait = typewriter.revealing ? 0 : wait + dt;

    if (wait > 2) {
        typewriter.restart();
        rows[3][1].restart();
    }
};

const LABEL = 12;
const GAP = 26;

window.draw = () => {
    const blocks = [...rows, ["{ reveal: 30 }: a typewriter", typewriter]];
    const heights = blocks.map(([, block]) => block.measure().height);
    const total = heights.reduce((sum, height) => sum + LABEL + 6 + height + GAP, -GAP);
    let y = round(total / 2);

    blocks.forEach(([code, block], index) => {
        noStroke().fill("#7f8794").textFont("monospace").textSize(12).textAlign("center", "top");
        text(code, 0, y);
        y -= LABEL + 6;
        fill("#f4f4f4").text(block, 0, y);
        y -= heights[index] + GAP;
    });
};
